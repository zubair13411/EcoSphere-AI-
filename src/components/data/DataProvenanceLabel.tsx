import React from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  FlaskConical,
  Gauge,
  HelpCircle,
  Sigma,
  User,
  XCircle,
} from 'lucide-react';
import { Badge, Tooltip } from '../ui';
import { cn } from '../../utils/ui';
import {
  buildOrderedProvenanceTags,
  formatQualityLabel,
  formatReviewStateLabel,
  formatTimestampPair,
  getQualityToneAndTooltip,
  getReviewToneAndTooltip,
  resolveStationStatusDisplay,
  type OrderedProvenanceTag,
} from '../../data/provenance';
import type {
  DataProvenanceContext,
  DeviceMode,
  Quality,
  ReviewState,
  StationStatus,
} from '../../data/types';

/* ==========================================================================
   Provenance Icons (§15.3)
   ========================================================================== */

const HollowDiamondIcon: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M6 1.5L10.5 6L6 10.5L1.5 6L6 1.5Z" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);

const DashedCircleIcon: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <circle
      cx="6"
      cy="6"
      r="4.2"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeDasharray="2.2 2.2"
    />
  </svg>
);

export function renderProvenanceTagIcon(iconKey: OrderedProvenanceTag['iconKey']): React.ReactNode {
  switch (iconKey) {
    case 'demo':
    case 'simulated':
      return <FlaskConical className="h-3 w-3" />;
    case 'measured':
      return <Gauge className="h-3 w-3" />;
    case 'imported':
      return <ArrowDownToLine className="h-3 w-3" />;
    case 'community':
      return <User className="h-3 w-3" />;
    case 'calculated':
      return <Sigma className="h-3 w-3" />;
    case 'inferred':
      return <HollowDiamondIcon />;
    case 'unavailable':
      return <DashedCircleIcon />;
    case 'review-verified':
      return <CheckCircle2 className="h-3 w-3" />;
    case 'review-pending':
      return <Clock className="h-3 w-3" />;
    case 'review-warn':
      return <AlertTriangle className="h-3 w-3" />;
    case 'quality-good':
      return <CheckCircle2 className="h-3 w-3" />;
    case 'quality-warn':
      return <AlertTriangle className="h-3 w-3" />;
    case 'quality-bad':
      return <XCircle className="h-3 w-3" />;
    case 'quality-missing':
      return <HelpCircle className="h-3 w-3" />;
    case 'confidence':
      return <HollowDiamondIcon />;
  }
}

/* ==========================================================================
   DataProvenanceLabel (§14.10, §15.3, §15.4)
   Strict display order: demo marker -> origin -> review state -> quality -> confidence.
   ========================================================================== */

export interface DataProvenanceLabelProps {
  provenance: DataProvenanceContext;
  variant?: 'chip' | 'inline' | 'detailed';
  size?: 'sm' | 'md';
  showReviewState?: boolean;
  showQuality?: boolean;
  showConfidence?: boolean;
  className?: string;
}

export const DataProvenanceLabel: React.FC<DataProvenanceLabelProps> = ({
  provenance,
  variant = 'chip',
  size = 'sm',
  showReviewState = true,
  showQuality = true,
  showConfidence = true,
  className,
}) => {
  const effectiveContext: DataProvenanceContext = showReviewState
    ? provenance
    : { ...provenance, reviewState: undefined };

  const tags = buildOrderedProvenanceTags(effectiveContext, {
    showQuality,
    showConfidence,
  }).filter((tag) => tag.category !== 'demo');

  if (variant === 'inline') {
    return (
      <span
        className={cn(
          'inline-flex flex-wrap items-center gap-x-2 gap-y-1 type-body-s text-[var(--color-text-secondary)]',
          className,
        )}
      >
        {tags.map((tag, index) => (
          <React.Fragment key={`${tag.category}-${tag.label}-${index}`}>
            {index > 0 && (
              <span className="text-[var(--color-text-muted)]" aria-hidden="true">
                ·
              </span>
            )}
            <Tooltip content={tag.tooltip}>
              <span
                tabIndex={0}
                className={cn(
                  'inline-flex items-center gap-1 rounded-[var(--radius-xs)] px-1 py-0.5 cursor-help',
                  tag.category === 'demo' &&
                    'bg-[var(--color-bg-simulated)] text-[var(--color-simulated)] pattern-hatch-simulated font-semibold text-[11px] px-1.5 border border-[var(--color-simulated)]/40',
                  tag.label === 'INFERRED' &&
                    'text-[var(--color-inferred)] font-medium border border-dashed border-[var(--color-inferred)]/50 px-1.5',
                )}
              >
                <span className="inline-flex shrink-0" aria-hidden="true">
                  {renderProvenanceTagIcon(tag.iconKey)}
                </span>
                <span className="font-medium tracking-[0.02em]">{tag.label}</span>
              </span>
            </Tooltip>
          </React.Fragment>
        ))}
      </span>
    );
  }

  const time = formatTimestampPair(provenance.observedAt);

  return (
    <div className={cn('inline-flex flex-col gap-1.5 max-w-full min-w-0', className)}>
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        {tags.map((tag, index) => (
          <Tooltip key={`${tag.category}-${tag.label}-${index}`} content={tag.tooltip}>
            <span tabIndex={0} className="inline-flex cursor-help rounded-[var(--radius-xs)]">
              <Badge
                text={tag.label}
                tone={tag.tone}
                size={size}
                icon={renderProvenanceTagIcon(tag.iconKey)}
              />
            </span>
          </Tooltip>
        ))}
      </div>

      {variant === 'detailed' && (
        <div className="type-body-s text-[var(--color-text-secondary)] space-y-0.5">
          <p>
            <span className="text-[var(--color-text-muted)]">Source: </span>
            <span>{provenance.sourceName ?? 'Unavailable'}</span>
            {provenance.method && (
              <>
                <span className="text-[var(--color-text-muted)]"> · Method: </span>
                <span>{provenance.method}</span>
              </>
            )}
          </p>
          {provenance.origin === 'INFERRED' && provenance.confidenceReason && (
            <p className="text-[var(--color-inferred)]">
              Estimate note: {provenance.confidenceReason}
            </p>
          )}
          {provenance.origin === 'UNAVAILABLE' && provenance.unavailableReason && (
            <p className="text-[var(--color-text-muted)]">{provenance.unavailableReason}</p>
          )}
          <p className="type-mono-s text-[var(--color-text-muted)]">
            Observed: {time.utc} ({time.local})
          </p>
        </div>
      )}
    </div>
  );
};

/* ==========================================================================
   Companion State Badges (§14.10, §15.3, §20.6)
   ========================================================================== */

export interface VerificationBadgeProps {
  reviewState: ReviewState | string;
  size?: 'sm' | 'md';
  className?: string;
}

export const VerificationBadge: React.FC<VerificationBadgeProps> = ({
  reviewState,
  size = 'md',
  className,
}) => {
  const { tone, tooltip, iconKey } = getReviewToneAndTooltip(reviewState);
  return (
    <Tooltip content={tooltip}>
      <span tabIndex={0} className={cn('inline-flex cursor-help', className)}>
        <Badge
          text={formatReviewStateLabel(reviewState)}
          tone={tone}
          size={size}
          icon={renderProvenanceTagIcon(iconKey)}
        />
      </span>
    </Tooltip>
  );
};

export interface QualityFlagProps {
  quality: Quality;
  size?: 'sm' | 'md';
  className?: string;
}

export const QualityFlag: React.FC<QualityFlagProps> = ({ quality, size = 'sm', className }) => {
  const { tone, tooltip, iconKey } = getQualityToneAndTooltip(quality);
  return (
    <Tooltip content={tooltip}>
      <span tabIndex={0} className={cn('inline-flex cursor-help', className)}>
        <Badge
          text={formatQualityLabel(quality)}
          tone={tone}
          size={size}
          icon={renderProvenanceTagIcon(iconKey)}
        />
      </span>
    </Tooltip>
  );
};

export interface StationStatusBadgeProps {
  status: StationStatus;
  mode?: DeviceMode;
  lastSeenAt?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export const StationStatusBadge: React.FC<StationStatusBadgeProps> = ({
  status,
  mode,
  lastSeenAt,
  size = 'md',
  className,
}) => {
  const display = resolveStationStatusDisplay(status, mode);
  const lastSeenInfo = lastSeenAt ? ` Latest: ${formatTimestampPair(lastSeenAt).utc}.` : '';

  return (
    <Tooltip content={`${display.tooltip}${lastSeenInfo}`}>
      <span tabIndex={0} className={cn('inline-flex cursor-help', className)}>
        <Badge text={display.label} tone={display.tone} size={size} />
      </span>
    </Tooltip>
  );
};

/* ==========================================================================
   ProvenanceSummary (§14.10, §15.4)
   Used in detail pages and panels to document full provenance metadata.
   ========================================================================== */

export interface ProvenanceSummaryProps {
  provenance: DataProvenanceContext;
  precisionM?: number;
  coverage?: string;
  variant?: 'compact' | 'full';
  className?: string;
}

export const ProvenanceSummary: React.FC<ProvenanceSummaryProps> = ({
  provenance,
  precisionM,
  coverage,
  variant = 'full',
  className,
}) => {
  const observed = formatTimestampPair(provenance.observedAt);
  const received = provenance.receivedAt ? formatTimestampPair(provenance.receivedAt) : null;

  return (
    <div
      className={cn(
        'rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-editorial)]/65 p-4 space-y-3',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-eyebrow text-[var(--color-text-accent)]">Data provenance</span>
        <DataProvenanceLabel provenance={provenance} size="sm" />
      </div>

      <dl
        className={cn(
          'grid gap-3',
          variant === 'compact' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
        )}
      >
        <div>
          <dt className="type-body-s text-[var(--color-text-muted)]">Source</dt>
          <dd className="type-body-s font-medium text-[var(--color-text-primary)]">
            {provenance.sourceName ?? 'Unavailable'}
          </dd>
        </div>
        <div>
          <dt className="type-body-s text-[var(--color-text-muted)]">Method / instrument</dt>
          <dd className="type-body-s text-[var(--color-text-primary)]">
            {provenance.method || provenance.instrument || 'Not provided'}
          </dd>
        </div>
        <div>
          <dt className="type-body-s text-[var(--color-text-muted)]">Observed (UTC)</dt>
          <dd className="type-mono-s text-[var(--color-text-primary)]">{observed.utc}</dd>
        </div>
        {variant === 'full' && (
          <>
            <div>
              <dt className="type-body-s text-[var(--color-text-muted)]">Received (UTC)</dt>
              <dd className="type-mono-s text-[var(--color-text-primary)]">
                {received ? received.utc : 'Not recorded'}
              </dd>
            </div>
            <div>
              <dt className="type-body-s text-[var(--color-text-muted)]">Location precision</dt>
              <dd className="type-mono-s text-[var(--color-text-primary)]">
                {typeof precisionM === 'number' ? `±${precisionM} m` : 'Not specified'}
              </dd>
            </div>
            {coverage && (
              <div>
                <dt className="type-body-s text-[var(--color-text-muted)]">Coverage</dt>
                <dd className="type-body-s text-[var(--color-text-primary)]">{coverage}</dd>
              </div>
            )}
          </>
        )}
      </dl>

      {provenance.reviewState === 'COMMUNITY_VERIFIED' && (
        <p className="type-body-s text-[var(--color-text-muted)] border-t border-[var(--color-border-subtle)] pt-2">
          Note: Community-verified means this record passed platform review; it is not scientific
          certification.
        </p>
      )}
    </div>
  );
};
