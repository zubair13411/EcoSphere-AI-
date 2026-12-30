/**
 * Pure provenance, timestamp, formatting, and aggregate summary helpers.
 * Implements Blueprint §15.1–§15.5, §18.5, and §20.6–§20.8.
 */

import type { BadgeTone } from '../components/ui';
import type {
  Confidence,
  DataProvenanceContext,
  DeviceMode,
  Origin,
  Quality,
  RiskLevel,
  StationStatus,
} from './types';

/* ==========================================================================
   1. Exact Label Formatting (§20.6, §15.3)
   UI labels use hyphens and spaces (COMMUNITY-REPORTED, UNDER REVIEW).
   ========================================================================== */

export function formatOriginLabel(origin: Origin): string {
  switch (origin) {
    case 'COMMUNITY_REPORTED':
      return 'COMMUNITY-REPORTED';
    default:
      return origin;
  }
}

export function formatReviewStateLabel(reviewState: string): string {
  switch (reviewState) {
    case 'DRAFT':
      return 'DRAFT';
    case 'SUBMITTED':
      return 'SUBMITTED';
    case 'NOT_REVIEWED':
      return 'NOT REVIEWED';
    case 'UNDER_REVIEW':
      return 'UNDER REVIEW';
    case 'NEEDS_INFORMATION':
    case 'ADDITIONAL_INFORMATION_REQUESTED':
      return 'ADDITIONAL INFO REQUESTED';
    case 'RESUBMITTED':
      return 'RESUBMITTED';
    case 'VERIFIED':
    case 'COMMUNITY_VERIFIED':
      return 'COMMUNITY-VERIFIED';
    case 'REJECTED':
      return 'REJECTED';
    case 'NOT_VERIFIED':
      return 'NOT VERIFIED';
    case 'NOT_SUBMITTED':
      return 'NOT SUBMITTED';
    case 'DUPLICATE':
      return 'DUPLICATE';
    case 'WITHDRAWN':
      return 'WITHDRAWN';
    default:
      return reviewState.replace(/_/g, ' ');
  }
}

export function formatQualityLabel(quality: Quality): string {
  switch (quality) {
    case 'NOT_ASSESSED':
      return 'NOT ASSESSED';
    default:
      return quality;
  }
}

export function formatConfidenceLabel(confidence: Confidence): string {
  switch (confidence) {
    case 'NOT_ASSESSED':
      return 'NOT ASSESSED';
    default:
      return `${confidence} CONFIDENCE`;
  }
}

export function formatRiskLevelLabel(level: RiskLevel): string {
  switch (level) {
    case 'LOW':
      return 'Low';
    case 'MODERATE':
      return 'Moderate';
    case 'HIGH':
      return 'High';
    case 'VERY_HIGH':
      return 'Very high';
    case 'INSUFFICIENT_DATA':
      return 'Insufficient data';
  }
}

/**
 * §20.6: A device with mode SIMULATED is shown as "Simulated" whatever its StationStatus,
 * and never as "Online".
 */
export function resolveStationStatusDisplay(
  status: StationStatus,
  mode?: DeviceMode,
): { label: string; tone: BadgeTone; tooltip: string } {
  if (mode === 'SIMULATED') {
    return {
      label: 'Simulated',
      tone: 'simulated',
      tooltip: 'Simulated generator — values are software-generated, not live sensor feeds.',
    };
  }

  switch (status) {
    case 'ONLINE':
      return {
        label: 'Online',
        tone: 'success',
        tooltip: 'Connected source delivering readings within expected interval.',
      };
    case 'DELAYED':
      return {
        label: 'Delayed',
        tone: 'warning',
        tooltip: 'The latest reading is older than expected.',
      };
    case 'OFFLINE':
      return {
        label: 'Offline',
        tone: 'error',
        tooltip: 'No message received within the timeout window.',
      };
    case 'NEVER_CONNECTED':
      return {
        label: 'Never connected',
        tone: 'neutral',
        tooltip: 'Station registered, waiting for first message.',
      };
    case 'DISABLED':
      return {
        label: 'Disabled',
        tone: 'neutral',
        tooltip: 'Station or device is currently disabled.',
      };
    case 'MANUAL':
      return {
        label: 'Manual sampling',
        tone: 'info',
        tooltip: 'Values are recorded from scheduled manual field samples.',
      };
  }
}

/* ==========================================================================
   2. Ordered Provenance Tags (§15.3)
   Strict display order: demo marker -> origin -> review state -> quality
   (+ confidence for INFERRED records, always with reason).
   ========================================================================== */

export interface OrderedProvenanceTag {
  category: 'demo' | 'origin' | 'review' | 'quality' | 'confidence';
  label: string;
  tone: BadgeTone;
  tooltip: string;
  iconKey:
    | 'demo'
    | 'simulated'
    | 'measured'
    | 'imported'
    | 'community'
    | 'calculated'
    | 'inferred'
    | 'unavailable'
    | 'review-verified'
    | 'review-pending'
    | 'review-warn'
    | 'quality-good'
    | 'quality-warn'
    | 'quality-bad'
    | 'quality-missing'
    | 'confidence';
}

export function getOriginTooltip(context: DataProvenanceContext): string {
  switch (context.origin) {
    case 'MEASURED':
      return `Measured by ${context.instrument || context.method || context.sourceName || 'a stated instrument or method'}.`;
    case 'IMPORTED':
      return `Imported from ${context.sourceName || 'an external source'}.`;
    case 'COMMUNITY_REPORTED':
      return 'Reported by a community member.';
    case 'CALCULATED':
      return `Calculated from ${context.method || 'stated values by a stated formula'}.`;
    case 'INFERRED':
      return `Estimated by ${context.method || context.sourceName || 'an analysis model'}. Not a direct measurement.`;
    case 'UNAVAILABLE':
      return context.unavailableReason || 'Measurement or input is not currently available.';
  }
}

export function getOriginTone(origin: Origin): BadgeTone {
  switch (origin) {
    case 'MEASURED':
      return 'neutral';
    case 'IMPORTED':
      return 'info';
    case 'COMMUNITY_REPORTED':
      return 'warning';
    case 'CALCULATED':
      return 'neutral';
    case 'INFERRED':
      return 'inferred';
    case 'UNAVAILABLE':
      return 'risk-unknown';
  }
}

export function getOriginIconKey(origin: Origin): OrderedProvenanceTag['iconKey'] {
  switch (origin) {
    case 'MEASURED':
      return 'measured';
    case 'IMPORTED':
      return 'imported';
    case 'COMMUNITY_REPORTED':
      return 'community';
    case 'CALCULATED':
      return 'calculated';
    case 'INFERRED':
      return 'inferred';
    case 'UNAVAILABLE':
      return 'unavailable';
  }
}

export function getReviewToneAndTooltip(reviewState: string): {
  tone: BadgeTone;
  tooltip: string;
  iconKey: OrderedProvenanceTag['iconKey'];
} {
  switch (reviewState) {
    case 'VERIFIED':
    case 'COMMUNITY_VERIFIED':
      return {
        tone: 'success',
        tooltip: "Passed the platform's community review; not scientific certification.",
        iconKey: 'review-verified',
      };
    case 'UNDER_REVIEW':
    case 'RESUBMITTED':
      return {
        tone: 'info',
        tooltip:
          reviewState === 'RESUBMITTED'
            ? 'Updated by contributor and awaiting follow-up review.'
            : 'Awaiting or currently undergoing reviewer assessment.',
        iconKey: 'review-pending',
      };
    case 'NEEDS_INFORMATION':
    case 'ADDITIONAL_INFORMATION_REQUESTED':
      return {
        tone: 'warning',
        tooltip: 'A reviewer asked the contributor for additional detail or evidence.',
        iconKey: 'review-warn',
      };
    case 'REJECTED':
    case 'NOT_VERIFIED':
      return {
        tone: 'error',
        tooltip: 'Evidence provided was insufficient to verify this observation.',
        iconKey: 'review-warn',
      };
    case 'DUPLICATE':
      return {
        tone: 'neutral',
        tooltip: 'Linked to an existing record for the same observation.',
        iconKey: 'review-pending',
      };
    case 'WITHDRAWN':
      return {
        tone: 'neutral',
        tooltip: 'Withdrawn by the record owner.',
        iconKey: 'review-pending',
      };
    case 'NOT_REVIEWED':
    default:
      return {
        tone: 'neutral',
        tooltip: 'No review has been requested or started yet.',
        iconKey: 'review-pending',
      };
  }
}

export function getQualityToneAndTooltip(quality: Quality): {
  tone: BadgeTone;
  tooltip: string;
  iconKey: OrderedProvenanceTag['iconKey'];
} {
  switch (quality) {
    case 'GOOD':
      return {
        tone: 'success',
        tooltip: 'Quality check: within expected instrument and range bounds.',
        iconKey: 'quality-good',
      };
    case 'SUSPECT':
      return {
        tone: 'warning',
        tooltip: 'Quality check: flagged as suspect and excluded from default summaries.',
        iconKey: 'quality-warn',
      };
    case 'POOR':
      return {
        tone: 'error',
        tooltip: 'Quality check: poor data quality; interpret with caution.',
        iconKey: 'quality-bad',
      };
    case 'MISSING':
      return {
        tone: 'risk-unknown',
        tooltip: 'Missing value — never converted to zero.',
        iconKey: 'quality-missing',
      };
    case 'NOT_ASSESSED':
    default:
      return {
        tone: 'neutral',
        tooltip: 'Quality checks have not been applied to this record yet.',
        iconKey: 'quality-missing',
      };
  }
}

/**
 * Builds provenance tags in strict Blueprint §15.3 order:
 * 1. Demo / Simulated markers
 * 2. Origin (exactly one)
 * 3. Review state (optional, for reviewable records)
 * 4. Quality (when shown/present)
 * 5. Confidence (for INFERRED records, always with reason)
 */
export function buildOrderedProvenanceTags(
  context: DataProvenanceContext,
  options?: {
    showQuality?: boolean;
    showConfidence?: boolean;
  },
): OrderedProvenanceTag[] {
  const tags: OrderedProvenanceTag[] = [];
  const showQuality = options?.showQuality ?? true;
  const showConfidence = options?.showConfidence ?? true;

  // 1. Demo markers (§15.3, §20.8)
  if (context.isSimulated) {
    tags.push({
      category: 'demo',
      label: 'SIMULATED',
      tone: 'simulated',
      iconKey: 'simulated',
      tooltip: 'Simulated value generated by software for demonstration or scenario testing.',
    });
  }
  if (context.isDemo) {
    tags.push({
      category: 'demo',
      label: 'DEMO',
      tone: 'simulated',
      iconKey: 'demo',
      tooltip: 'Demo example record. Nothing here is a real environmental measurement.',
    });
  }

  // 2. Origin
  tags.push({
    category: 'origin',
    label: formatOriginLabel(context.origin),
    tone: getOriginTone(context.origin),
    iconKey: getOriginIconKey(context.origin),
    tooltip: getOriginTooltip(context),
  });

  // 3. Review state (for reviewable records)
  if (context.reviewState) {
    const rev = getReviewToneAndTooltip(context.reviewState);
    tags.push({
      category: 'review',
      label: formatReviewStateLabel(context.reviewState),
      tone: rev.tone,
      iconKey: rev.iconKey,
      tooltip: rev.tooltip,
    });
  }

  // 4. Quality
  if (showQuality && context.quality) {
    const q = getQualityToneAndTooltip(context.quality);
    tags.push({
      category: 'quality',
      label: formatQualityLabel(context.quality),
      tone: q.tone,
      iconKey: q.iconKey,
      tooltip: q.tooltip,
    });
  }

  // 5. Confidence (inference only, always with reason)
  if (showConfidence && context.origin === 'INFERRED' && context.confidence) {
    const reasonText =
      context.confidenceReason || 'How much the available data supports this estimate.';
    tags.push({
      category: 'confidence',
      label: formatConfidenceLabel(context.confidence),
      tone: 'inferred',
      iconKey: 'confidence',
      tooltip: `${reasonText} Confidence reflects data support, not guaranteed accuracy.`,
    });
  }

  return tags;
}

/* ==========================================================================
   3. Measurement Value & Timestamp Formatting (§15.4, §20.5, §20.6)
   ========================================================================== */

export interface FormattedMeasurementValue {
  isAvailable: boolean;
  formattedNumber: string;
  unit: string;
  displayText: string;
}

/**
 * Formats a measurement while strictly forbidding null -> 0 coercion.
 */
export function formatMeasurementValue(
  value: number | null | undefined,
  unit: string,
  origin: Origin,
  quality?: Quality,
): FormattedMeasurementValue {
  if (
    value === null ||
    value === undefined ||
    Number.isNaN(value) ||
    origin === 'UNAVAILABLE' ||
    quality === 'MISSING'
  ) {
    return {
      isAvailable: false,
      formattedNumber: '—',
      unit,
      displayText: 'Unavailable',
    };
  }

  const abs = Math.abs(value);
  const decimals = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  const formattedNumber = Number.isInteger(value)
    ? String(value)
    : Number(value.toFixed(decimals)).toString();

  return {
    isAvailable: true,
    formattedNumber,
    unit,
    displayText: unit ? `${formattedNumber} ${unit}` : formattedNumber,
  };
}

export interface FormattedTimestampPair {
  utc: string;
  local: string;
  shortDate: string;
  relative: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Formats an ISO-8601 UTC timestamp for display in both stored UTC and viewer local time with zone.
 */
export function formatTimestampPair(
  isoUtc: string,
  referenceNowMs?: number,
): FormattedTimestampPair {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) {
    return {
      utc: 'Timestamp unavailable',
      local: 'Timestamp unavailable',
      shortDate: 'Unavailable',
      relative: 'Unknown time',
    };
  }

  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  const utc = `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
  const shortDate = `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${hh}:${min} UTC`;

  let local = utc;
  try {
    local = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(date);
  } catch {
    local = utc;
  }

  let relative = shortDate;
  if (typeof referenceNowMs === 'number') {
    const diffMs = referenceNowMs - date.getTime();
    const diffMin = Math.round(diffMs / 60000);
    if (diffMin >= 0 && diffMin < 1) {
      relative = 'just now';
    } else if (diffMin >= 1 && diffMin < 60) {
      relative = `${diffMin}m ago`;
    } else if (diffMin >= 60 && diffMin < 1440) {
      const hrs = Math.round(diffMin / 60);
      relative = `${hrs}h ago`;
    } else if (diffMin >= 1440) {
      const days = Math.round(diffMin / 1440);
      relative = `${days}d ago`;
    }
  }

  return { utc, local, shortDate, relative };
}

/**
 * §15.4 Screen-reader reading order:
 * "7.1 pH, measured, quality good, 3 March 14:00 UTC", with "Demo" / "Simulated" first when applicable.
 */
export function buildMeasurementAriaLabel(params: {
  value: number | null | undefined;
  unit: string;
  parameter?: string;
  context: DataProvenanceContext;
}): string {
  const { value, unit, parameter, context } = params;
  const formatted = formatMeasurementValue(value, unit, context.origin, context.quality);
  const time = formatTimestampPair(context.observedAt);

  const parts: string[] = [];
  if (context.isSimulated) {
    parts.push('Simulated');
  }
  if (context.isDemo) {
    parts.push('Demo');
  }

  const valuePhrase = formatted.isAvailable
    ? `${formatted.formattedNumber} ${unit}`.trim()
    : `${parameter ? `${parameter} ` : ''}unavailable`;
  parts.push(valuePhrase);

  parts.push(formatOriginLabel(context.origin).toLowerCase());

  if (context.reviewState) {
    parts.push(formatReviewStateLabel(context.reviewState).toLowerCase());
  }

  if (context.quality) {
    parts.push(`quality ${formatQualityLabel(context.quality).toLowerCase()}`);
  }

  if (context.origin === 'INFERRED' && context.confidence) {
    parts.push(`confidence ${context.confidence.toLowerCase().replace(/_/g, ' ')}`);
  }

  parts.push(time.shortDate);

  return parts.join(', ');
}

/* ==========================================================================
   4. Aggregate & Chart Summary Helpers (§15.1, §15.5)
   ========================================================================== */

export interface AggregateOriginSummary {
  totalCount: number;
  availableCount: number;
  missingCount: number;
  completenessPct: number;
  isDemo: boolean;
  isSimulated: boolean;
  hasMixedSimulatedAndPhysical: boolean;
  originCounts: Partial<Record<Origin, number>>;
  summaryText: string;
}

/**
 * §15.5: Lists input origins ("12 measured, 3 imported").
 * If any input is simulated, aggregate is SIMULATED.
 * Shows count and completeness with every summary.
 */
export function summarizeAggregateOrigins(
  records: readonly Pick<
    DataProvenanceContext,
    'origin' | 'isDemo' | 'isSimulated' | 'quality'
  >[],
): AggregateOriginSummary {
  const originCounts: Partial<Record<Origin, number>> = {};
  let availableCount = 0;
  let missingCount = 0;
  let isDemo = false;
  let isSimulated = false;
  let hasPhysicalMeasured = false;

  for (const record of records) {
    originCounts[record.origin] = (originCounts[record.origin] ?? 0) + 1;
    if (record.origin === 'UNAVAILABLE' || record.quality === 'MISSING') {
      missingCount += 1;
    } else {
      availableCount += 1;
    }
    if (record.isDemo) isDemo = true;
    if (record.isSimulated) isSimulated = true;
    if (!record.isSimulated && record.origin === 'MEASURED') {
      hasPhysicalMeasured = true;
    }
  }

  const totalCount = records.length;
  const completenessPct = totalCount === 0 ? 0 : Math.round((availableCount / totalCount) * 100);

  const countParts = (Object.entries(originCounts) as [Origin, number][])
    .filter(([, count]) => count > 0)
    .map(([origin, count]) => `${count} ${formatOriginLabel(origin).toLowerCase()}`);

  const summaryText =
    totalCount === 0
      ? '0 records'
      : `${countParts.join(', ')} (${availableCount} of ${totalCount} available, ${completenessPct}%)`;

  return {
    totalCount,
    availableCount,
    missingCount,
    completenessPct,
    isDemo,
    isSimulated,
    hasMixedSimulatedAndPhysical: isSimulated && hasPhysicalMeasured,
    originCounts,
    summaryText,
  };
}

/**
 * §15.1 Chart text summary template:
 * "{Metric} at {location}, {from} to {to}. {n} readings, ranging {min} to {max} {unit}. {gaps} gaps. Source: {source}."
 */
export function buildChartTextSummary(params: {
  metric: string;
  location: string;
  from: string;
  to: string;
  values: Array<number | null | undefined>;
  unit: string;
  source: string;
}): string {
  const { metric, location, from, to, values, unit, source } = params;
  const numericValues = values.filter(
    (v): v is number => typeof v === 'number' && !Number.isNaN(v),
  );
  const gaps = values.length - numericValues.length;

  if (numericValues.length === 0) {
    return `${metric} at ${location}, ${from} to ${to}. 0 numeric readings (${gaps} gaps). Source: ${source}.`;
  }

  const min = Math.min(...numericValues);
  const max = Math.max(...numericValues);
  const unitSuffix = unit ? ` ${unit}` : '';

  return `${metric} at ${location}, ${from} to ${to}. ${numericValues.length} readings, ranging ${min} to ${max}${unitSuffix}. ${gaps} ${gaps === 1 ? 'gap' : 'gaps'}. Source: ${source}.`;
}
