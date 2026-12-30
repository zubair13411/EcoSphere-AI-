import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Trash2,
} from 'lucide-react';
import type { InterventionStage, InterventionVerification } from '../../data/types';
import type {
  F16InterventionDetail,
  F16InterventionSummary,
  InterventionIndicatorServer,
  InterventionMilestoneServer,
} from '../../server/interventions/interventionTypes';
import {
  categoryLabel,
  computeIndicatorDelta,
  computeLoopProgress,
  computeOverdueDays,
  formatParticipantPrivacySummary,
  stageLabel,
  verificationLabel,
} from './interventionLogic';
import { cn } from '../../utils/ui';
import { ProgressBar } from '../../components/ui';

/* ==========================================================================
   Lifecycle Stage Badge (strictly separate from verification state)
   ========================================================================== */
export const StageBadge: React.FC<{ stage: InterventionStage; className?: string }> = ({
  stage,
  className,
}) => {
  const styles: Record<InterventionStage, string> = {
    DRAFT: 'bg-[var(--color-bg-sunken)] text-[var(--color-text-secondary)] border-[var(--color-border-subtle)]',
    PROPOSED: 'bg-sky-50 text-sky-900 border-sky-200',
    APPROVED: 'bg-zinc-100 text-zinc-900 border-zinc-300',
    IN_PROGRESS: 'bg-amber-50 text-amber-900 border-amber-200',
    PAUSED: 'bg-orange-50 text-orange-900 border-orange-200',
    COMPLETED: 'bg-emerald-50 text-emerald-900 border-emerald-200',
    CANCELLED: 'bg-rose-50 text-rose-900 border-rose-200',
  };
  const resolvedStyle = styles[stage] ?? styles.DRAFT;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide border rounded-[var(--radius-xs)] whitespace-nowrap',
        resolvedStyle,
        className,
      )}
    >
      <span className="inline-block h-1.5 w-1.5 rounded-none bg-current opacity-80" aria-hidden="true" />
      <span>{stageLabel(stage)}</span>
    </span>
  );
};

/* ==========================================================================
   Verification State Badge (Completed != Verified!)
   ========================================================================== */
export const VerificationBadge: React.FC<{ state: InterventionVerification; className?: string }> = ({
  state,
  className,
}) => {
  const meta: Record<InterventionVerification, { cls: string; Icon: React.FC<{ className?: string }> }> = {
    NOT_SUBMITTED: {
      cls: 'bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] border-[var(--color-border-subtle)]',
      Icon: Circle,
    },
    UNDER_REVIEW: {
      cls: 'bg-amber-50 text-amber-900 border-amber-300',
      Icon: Clock,
    },
    NEEDS_INFORMATION: {
      cls: 'bg-orange-50 text-orange-900 border-orange-300',
      Icon: ShieldQuestion,
    },
    COMMUNITY_VERIFIED: {
      cls: 'bg-emerald-100 text-emerald-950 border-emerald-400',
      Icon: ShieldCheck,
    },
    NOT_VERIFIED: {
      cls: 'bg-rose-50 text-rose-900 border-rose-300',
      Icon: ShieldAlert,
    },
  };
  const rawState = String(state ?? 'NOT_SUBMITTED').toUpperCase();
  const normalizedState = (rawState === 'VERIFIED' ? 'COMMUNITY_VERIFIED' : rawState) as InterventionVerification;
  const { cls, Icon } = meta[normalizedState] ?? meta.NOT_SUBMITTED;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold border rounded-[var(--radius-xs)] whitespace-nowrap',
        cls,
        className,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{verificationLabel(normalizedState)}</span>
    </span>
  );
};

/* ==========================================================================
   5-Stage LoopTracker (Evidence -> Plan -> Action -> Outcome -> Verification)
   ========================================================================== */
export const LoopTracker: React.FC<{
  linkedEvidenceCount: number;
  stage: InterventionStage;
  verificationState: InterventionVerification;
  hasAfterData: boolean;
}> = ({ linkedEvidenceCount, stage, verificationState, hasAfterData }) => {
  const steps = computeLoopProgress({ linkedEvidenceCount, stage, verificationState, hasAfterData });

  return (
    <nav aria-label="Intervention loop progress" className="w-full overflow-x-auto">
      <ol className="flex items-stretch min-w-[520px] gap-2">
        {steps.map((step, idx) => {
          const isDone = step.state === 'done';
          const isCurrent = step.state === 'current';
          return (
            <li
              key={step.key}
              aria-current={isCurrent ? 'step' : undefined}
              className={cn(
                'flex-1 flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--radius-s)] border transition-colors',
                isDone
                  ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                  : isCurrent
                    ? 'bg-[var(--color-bg-raised)] border-[var(--color-action-primary)] text-[var(--color-text-primary)] shadow-sm'
                    : 'bg-[var(--color-bg-sunken)]/60 border-[var(--color-border-subtle)] text-[var(--color-text-muted)]',
              )}
            >
              <span
                className={cn(
                  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-xs)] text-[11px] font-bold border',
                  isDone
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : isCurrent
                      ? 'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] border-[var(--color-action-primary)]'
                      : 'bg-[var(--color-bg-surface)] text-[var(--color-text-muted)] border-[var(--color-border-subtle)]',
                )}
              >
                {isDone ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : idx + 1}
              </span>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight truncate">{step.label}</div>
                <div className="text-[10px] uppercase tracking-wider opacity-75">
                  {isDone ? 'Done' : isCurrent ? 'Active' : 'Upcoming'}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

/* ==========================================================================
   MilestoneTimeline (with explicit overdue labels)
   ========================================================================== */
export const MilestoneTimeline: React.FC<{
  milestones: InterventionMilestoneServer[];
  canEdit: boolean;
  onToggleComplete?: (ms: InterventionMilestoneServer) => void;
  onDelete?: (ms: InterventionMilestoneServer) => void;
  busyId?: string | null;
}> = ({ milestones, canEdit, onToggleComplete, onDelete, busyId }) => {
  if (milestones.length === 0) {
    return (
      <p className="text-sm text-[var(--color-text-secondary)] py-4">
        No milestones defined yet.
      </p>
    );
  }

  return (
    <ol className="relative border-l border-[var(--color-border-subtle)] ml-3 space-y-4 py-1">
      {milestones.map((ms) => {
        const overdueDays = computeOverdueDays(ms.dueDate, ms.completed);
        return (
          <li key={ms.id} className="pl-5 relative">
            <span
              aria-hidden="true"
              className={cn(
                'absolute -left-[9px] top-1 flex h-4 w-4 items-center justify-center rounded-[var(--radius-xs)] border',
                ms.completed
                  ? 'bg-emerald-700 border-emerald-700 text-white'
                  : overdueDays > 0
                    ? 'bg-rose-100 border-rose-500 text-rose-800'
                    : 'bg-[var(--color-bg-surface)] border-[var(--color-border-control)]',
              )}
            >
              {ms.completed && <CheckCircle2 className="h-3 w-3" />}
            </span>
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'text-sm font-semibold',
                      ms.completed
                        ? 'line-through text-[var(--color-text-muted)]'
                        : 'text-[var(--color-text-primary)]',
                    )}
                  >
                    {ms.title}
                  </span>
                  {ms.completed ? (
                    <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-[var(--radius-xs)]">
                      Done
                    </span>
                  ) : overdueDays > 0 ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-[var(--radius-xs)]">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      Overdue by {overdueDays} {overdueDays === 1 ? 'day' : 'days'}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-[var(--color-text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="tabular-nums-lining">Due: {ms.dueDate.slice(0, 10)}</span>
                  <span>Owner: {ms.ownerDisplay}</span>
                  {ms.completedAt && (
                    <span className="tabular-nums-lining">
                      Completed: {ms.completedAt.slice(0, 10)}
                    </span>
                  )}
                </div>
              </div>

              {canEdit && (
                <div className="flex items-center gap-2 shrink-0">
                  {onToggleComplete && (
                    <button
                      type="button"
                      disabled={busyId === ms.id}
                      onClick={() => onToggleComplete(ms)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] hover:bg-[var(--color-bg-sunken)] disabled:opacity-50"
                    >
                      {ms.completed ? 'Reopen' : 'Mark complete'}
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      disabled={busyId === ms.id}
                      onClick={() => onDelete(ms)}
                      aria-label={`Delete milestone ${ms.title}`}
                      className="p-1.5 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-rose-700 hover:border-rose-300 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};

/* ==========================================================================
   BeforeAfterComparison (never coerces null to 0)
   ========================================================================== */
export const BeforeAfterComparison: React.FC<{
  indicators: InterventionIndicatorServer[];
  compact?: boolean;
}> = ({ indicators, compact = false }) => {
  if (indicators.length === 0) {
    return (
      <div className="p-4 rounded-[var(--radius-s)] border border-dashed border-[var(--color-border-control)] text-sm text-[var(--color-text-secondary)]">
        No indicators defined for this intervention.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
      <table className="w-full text-left border-collapse text-sm">
        <thead className="bg-[var(--color-bg-sunken)] text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] border-b border-[var(--color-border-subtle)]">
          <tr>
            <th className="px-3.5 py-2.5">Indicator</th>
            <th className="px-3.5 py-2.5">Method</th>
            <th className="px-3.5 py-2.5">Before (Baseline)</th>
            <th className="px-3.5 py-2.5">After</th>
            <th className="px-3.5 py-2.5">Observed Change</th>
            {!compact && <th className="px-3.5 py-2.5">Origin</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
          {indicators.map((ind) => {
            const delta = computeIndicatorDelta(ind.before, ind.after);
            return (
              <tr key={ind.id}>
                <td className="px-3.5 py-2.5 font-medium text-[var(--color-text-primary)]">
                  <div>{ind.name}</div>
                  <div className="text-[11px] text-[var(--color-text-muted)] font-normal">{ind.unit}</div>
                </td>
                <td className="px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)]">{ind.method}</td>
                <td className="px-3.5 py-2.5 tabular-nums-lining">
                  {ind.before === null ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-[var(--radius-xs)]">
                      Not measured
                    </span>
                  ) : (
                    <span className="font-mono text-xs">{ind.before} {ind.unit}</span>
                  )}
                </td>
                <td className="px-3.5 py-2.5 tabular-nums-lining">
                  {ind.after === null ? (
                    <span className="text-xs text-[var(--color-text-muted)] italic">Not yet collected</span>
                  ) : (
                    <span className="font-mono text-xs">{ind.after} {ind.unit}</span>
                  )}
                </td>
                <td className="px-3.5 py-2.5 tabular-nums-lining text-xs">
                  {delta.status === 'MEASURED' ? (
                    <span className="font-mono font-semibold text-[var(--color-text-primary)]">
                      {delta.absolute! > 0 ? `+${delta.absolute}` : delta.absolute} {ind.unit}
                      {delta.percent !== null && (
                        <span className="text-[var(--color-text-muted)] font-normal ml-1">
                          ({delta.percent > 0 ? `+${delta.percent}` : delta.percent}%)
                        </span>
                      )}
                    </span>
                  ) : delta.status === 'MISSING_BASELINE' ? (
                    <span className="text-amber-800">No baseline</span>
                  ) : (
                    <span className="text-[var(--color-text-muted)]">Not measured</span>
                  )}
                </td>
                {!compact && (
                  <td className="px-3.5 py-2.5">
                    <span className="text-[10px] font-mono uppercase text-[var(--color-text-secondary)] bg-[var(--color-bg-sunken)] px-1.5 py-0.5 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)]">
                      {ind.origin.replace(/_/g, ' ')}
                    </span>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/* ==========================================================================
   ImpactReportView (§12.16 structured final report summary)
   ========================================================================== */
export const ImpactReportView: React.FC<{ detail: F16InterventionDetail }> = ({ detail }) => {
  const pct =
    detail.milestonesTotal > 0
      ? Math.round((detail.milestonesCompleted / detail.milestonesTotal) * 100)
      : 0;

  return (
    <div className="space-y-6 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border-subtle)] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Intervention Impact Report · {detail.id}
          </p>
          <h3 className="type-heading-m text-[var(--color-text-primary)] mt-1">{detail.title}</h3>
          <p className="text-xs text-[var(--color-text-secondary)] mt-1">
            {categoryLabel(detail.category)} · {detail.locationLabel} ·{' '}
            {detail.start?.slice(0, 10) || '—'} to {detail.end?.slice(0, 10) || '—'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StageBadge stage={detail.stage} />
          <VerificationBadge state={detail.verificationState} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div className="space-y-1">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Problem & Linked Evidence
          </h4>
          <p className="text-[var(--color-text-secondary)]">{detail.problem}</p>
          {detail.linkedEvidence.length > 0 && (
            <p className="text-xs font-mono text-[var(--color-text-muted)]">
              Linked refs: {detail.linkedEvidence.join(', ')}
            </p>
          )}
        </div>
        <div className="space-y-1">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Action Taken & Safety
          </h4>
          <p className="text-[var(--color-text-secondary)]">{detail.action}</p>
          <p className="text-xs text-[var(--color-text-muted)]">
            Safety / Permissions: {detail.safetyPermissions}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/50 border border-[var(--color-border-subtle)] space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Participation (Privacy-Safe Summary)
          </h4>
          <p className="text-sm text-[var(--color-text-primary)]">
            {formatParticipantPrivacySummary(detail.participantsCount)}
          </p>
          <ProgressBar
            value={detail.milestonesCompleted}
            max={Math.max(1, detail.milestonesTotal)}
            label={`Milestones completed (${detail.milestonesCompleted} / ${detail.milestonesTotal})`}
          />
          <p className="text-[11px] text-[var(--color-text-muted)]">{pct}% plan completion</p>
        </div>

        <div className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/50 border border-[var(--color-border-subtle)] space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Resources Planned vs. Used
          </h4>
          {detail.resources.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)]">No resources recorded.</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {detail.resources.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--color-text-primary)]">{r.item}</span>
                  <span className="text-[var(--color-text-secondary)] tabular-nums-lining">
                    Planned: {r.quantityPlanned} · Used: {r.quantityUsed ?? 'Not recorded'} ({r.status})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
          Before / After Indicators
        </h4>
        <BeforeAfterComparison indicators={detail.indicators} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm border-t border-[var(--color-border-subtle)] pt-4">
        <div className="space-y-1">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            What Could Not Be Measured
          </h4>
          <p className="text-xs text-[var(--color-text-secondary)]">
            {detail.unmeasurableNotes ||
              (detail.hasAfterData
                ? 'All listed indicators recorded.'
                : 'Post-intervention values not yet measured.')}
          </p>
        </div>
        <div className="space-y-1">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Limitations & Other Possible Causes
          </h4>
          <p className="text-xs text-[var(--color-text-secondary)]">
            {detail.limitationsNotes ||
              'Post-intervention change alone does not prove causality; seasonal, weather, or concurrent activity changes may contribute.'}
          </p>
        </div>
        <div className="space-y-1">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Lessons Learned
          </h4>
          <p className="text-xs text-[var(--color-text-secondary)]">
            {detail.lessonsLearned || 'No lessons learned recorded yet.'}
          </p>
        </div>
      </div>
    </div>
  );
};

/* ==========================================================================
   Lightweight SVG Coordinate Map for Interventions (real stored coords only)
   ========================================================================== */
export const InterventionsCoordinateMap: React.FC<{
  items: F16InterventionSummary[];
  onOpen: (id: string) => void;
}> = ({ items, onOpen }) => {
  const plotted = items.filter(
    (i): i is F16InterventionSummary & { lat: number; lng: number } =>
      typeof i.lat === 'number' && Number.isFinite(i.lat) && typeof i.lng === 'number' && Number.isFinite(i.lng),
  );
  const missingCount = items.length - plotted.length;

  if (plotted.length === 0) {
    return (
      <div className="p-8 rounded-[var(--radius-m)] border border-dashed border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-center">
        <p className="text-sm font-medium text-[var(--color-text-primary)]">
          No georeferenced interventions to plot.
        </p>
        <p className="text-xs text-[var(--color-text-secondary)] mt-1">
          {missingCount > 0
            ? `${missingCount} intervention(s) do not have latitude/longitude coordinates recorded.`
            : 'Add latitude and longitude coordinates when proposing an intervention to view it on this map.'}
        </p>
      </div>
    );
  }

  const lats = plotted.map((p) => p.lat);
  const lngs = plotted.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const padLat = Math.max(0.02, (maxLat - minLat) * 0.25);
  const padLng = Math.max(0.02, (maxLng - minLng) * 0.25);
  const W = 760;
  const H = 300;
  const padX = 52;
  const padY = 32;
  const toX = (lng: number) =>
    padX + ((lng - (minLng - padLng)) / Math.max(1e-6, maxLng - minLng + padLng * 2)) * (W - padX * 2);
  const toY = (lat: number) =>
    H - padY - ((lat - (minLat - padLat)) / Math.max(1e-6, maxLat - minLat + padLat * 2)) * (H - padY * 2);

  const stageColor = (stage: InterventionStage) => {
    if (stage === 'COMPLETED') return '#047857';
    if (stage === 'IN_PROGRESS') return '#b45309';
    if (stage === 'APPROVED') return '#334155';
    if (stage === 'CANCELLED') return '#be123c';
    return '#0369a1';
  };

  return (
    <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
        <span>Showing {plotted.length} georeferenced intervention(s) (EPSG:4326)</span>
        {missingCount > 0 && <span>{missingCount} without coordinates omitted (never fabricated)</span>}
      </div>
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto min-w-[480px] rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40"
          role="img"
          aria-label="Environmental interventions coordinate map"
        >
          {[0.25, 0.5, 0.75].map((f) => (
            <React.Fragment key={f}>
              <line
                x1={padX}
                x2={W - padX}
                y1={padY + f * (H - padY * 2)}
                y2={padY + f * (H - padY * 2)}
                stroke="currentColor"
                strokeOpacity="0.12"
                strokeDasharray="4 4"
              />
              <line
                y1={padY}
                y2={H - padY}
                x1={padX + f * (W - padX * 2)}
                x2={padX + f * (W - padX * 2)}
                stroke="currentColor"
                strokeOpacity="0.12"
                strokeDasharray="4 4"
              />
            </React.Fragment>
          ))}
          {plotted.map((item) => {
            const cx = toX(item.lng);
            const cy = toY(item.lat);
            return (
              <g
                key={item.id}
                onClick={() => onOpen(item.id)}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen(item.id);
                  }
                }}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={8}
                  fill={stageColor(item.stage)}
                  stroke="#ffffff"
                  strokeWidth={2}
                />
                <text
                  x={cx + 11}
                  y={cy + 4}
                  fontSize={11}
                  fill="currentColor"
                  className="font-medium"
                >
                  {item.title.length > 26 ? `${item.title.slice(0, 26)}…` : item.title}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
