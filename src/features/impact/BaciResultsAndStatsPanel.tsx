import React from 'react';
import { Badge, Panel } from '../../components/ui';
import type { ImpactEvaluationResultRecord } from '../../server/impact/impactTypes';

interface BaciResultsAndStatsPanelProps {
  evaluationId: string;
  parameterCode: string;
  unit: string;
  result: ImpactEvaluationResultRecord | null;
  isSyntheticTestData: boolean;
}

interface CellSummary {
  n: number;
  mean: number | null;
  median: number | null;
  sd: number | null;
  se: number | null;
  min: number | null;
  max: number | null;
  siteCount?: number;
  propagatedMeasurementSe?: number | null;
}

interface TimeBucket {
  bucket: string;
  periodRole: string;
  treatment: { n: number; mean: number | null; ciLow: number | null; ciHigh: number | null };
  control: { n: number; mean: number | null; ciLow: number | null; ciHigh: number | null };
  isMissingBoth: boolean;
  isMissingOneGroup: boolean;
}

function fmt(val: unknown, digits = 3): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'N/A';
  return val.toFixed(digits);
}

function fmtP(val: unknown): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'N/A';
  if (val < 0.0001) return '< 0.0001';
  return val.toFixed(4);
}

export const BaciResultsAndStatsPanel: React.FC<BaciResultsAndStatsPanelProps> = ({
  parameterCode,
  unit,
  result,
  isSyntheticTestData,
}) => {
  if (!result) {
    return (
      <Panel title="BACI Results & Statistical Models">
        <p className="text-sm text-slate-600">
          Select an executed evaluation or run a new BACI evaluation in the <strong>BACI Wizard</strong> tab to inspect
          group comparisons, counterfactual trajectories, statistical models, and residual diagnostics.
        </p>
      </Panel>
    );
  }

  const gs = (result.groupSummaries ?? {}) as {
    cells?: Record<string, CellSummary>;
    treatmentDelta?: number | null;
    controlDelta?: number | null;
    counterfactualTreatmentAfter?: number | null;
    propagatedMeasurementUncertaintySe?: number | null;
    balanceRatio?: number;
    missingCells?: string[];
  };

  const cells = gs.cells ?? {};
  const tb = cells.treatment_before ?? { n: 0, mean: null, median: null, sd: null, se: null, min: null, max: null };
  const ta = cells.treatment_after ?? { n: 0, mean: null, median: null, sd: null, se: null, min: null, max: null };
  const cb = cells.control_before ?? { n: 0, mean: null, median: null, sd: null, se: null, min: null, max: null };
  const ca = cells.control_after ?? { n: 0, mean: null, median: null, sd: null, se: null, min: null, max: null };

  // Grouped comparison SVG (Before -> After lines + Counterfactual dashed line)
  const barVals = [tb.mean, ta.mean, cb.mean, ca.mean, gs.counterfactualTreatmentAfter].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v),
  );
  const yMin = barVals.length ? Math.min(...barVals) * 0.85 : 0;
  const yMax = barVals.length ? Math.max(...barVals) * 1.15 : 10;
  const ySpan = Math.max(1e-3, yMax - yMin);
  const mapY = (v: number) => 170 - ((v - yMin) / ySpan) * 135;

  // Time series SVG
  const ts = (result.timeSeries ?? {}) as { frequency?: string; buckets?: TimeBucket[]; gapCount?: number };
  const buckets = ts.buckets ?? [];
  const tsVals: number[] = [];
  for (const b of buckets) {
    if (b.treatment.ciLow !== null) tsVals.push(b.treatment.ciLow);
    if (b.treatment.ciHigh !== null) tsVals.push(b.treatment.ciHigh);
    if (b.control.ciLow !== null) tsVals.push(b.control.ciLow);
    if (b.control.ciHigh !== null) tsVals.push(b.control.ciHigh);
  }
  const tsMin = tsVals.length ? Math.min(...tsVals) * 0.92 : 0;
  const tsMax = tsVals.length ? Math.max(...tsVals) * 1.08 : 10;
  const tsSpan = Math.max(1e-3, tsMax - tsMin);
  const mapTsX = (i: number) => (buckets.length <= 1 ? 300 : 50 + (i / (buckets.length - 1)) * 520);
  const mapTsY = (v: number) => 175 - ((v - tsMin) / tsSpan) * 140;

  // Build non-bridging polyline segments so missing-data gaps stay visibly broken!
  const buildSegments = (group: 'treatment' | 'control') => {
    const segs: string[] = [];
    let current: string[] = [];
    buckets.forEach((b, i) => {
      const m = b[group].mean;
      if (m !== null && Number.isFinite(m)) {
        current.push(`${mapTsX(i).toFixed(1)},${mapTsY(m).toFixed(1)}`);
      } else if (current.length > 0) {
        segs.push(current.join(' '));
        current = [];
      }
    });
    if (current.length > 0) segs.push(current.join(' '));
    return segs;
  };

  const tSegs = buildSegments('treatment');
  const cSegs = buildSegments('control');
  const diag = (result.diagnostics ?? {}) as Record<string, unknown>;

  const modelEntries = Object.entries(result.models ?? {});

  const interpTone: 'success' | 'warning' | 'error' | 'info' =
    result.interpretationCategory === 'ASSOCIATED_IMPROVEMENT' ||
    result.interpretationCategory === 'STATISTICALLY_SUPPORTED_MOVEMENT_TOWARD_OPTIMAL_RANGE'
      ? 'success'
      : result.interpretationCategory === 'ASSOCIATED_DETERIORATION' ||
          result.interpretationCategory === 'STATISTICALLY_SUPPORTED_SHIFT_OUTSIDE_OPTIMAL_RANGE'
        ? 'error'
        : 'warning';

  return (
    <div className="space-y-5">
      {/* Primary BACI Outcome Header */}
      <Panel title={`Primary BACI Estimate — ${parameterCode.toUpperCase()} (${unit})`}>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <Badge text={result.interpretationCategory.replace(/_/g, ' ')} tone={interpTone} />
          <Badge text={`Model: ${result.primaryModelType}`} tone="info" />
          <Badge text={result.causalQualification.replace(/_/g, ' ')} tone="warning" />
          {isSyntheticTestData && <Badge text="SYNTHETIC TEST DATA" tone="warning" />}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">BACI Effect</p>
            <p className="text-xl font-semibold text-slate-900 mt-1">
              {result.baciEstimate !== null ? `${result.baciEstimate >= 0 ? '+' : ''}${fmt(result.baciEstimate, 3)}` : 'N/A'}{' '}
              <span className="text-xs font-normal text-slate-500">{unit}</span>
            </p>
            <p className="text-xs text-slate-500 mt-0.5">(T_after − T_before) − (C_after − C_before)</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">95% Confidence Interval</p>
            <p className="text-base font-semibold text-slate-900 mt-1">
              {result.ciLower95 !== null && result.ciUpper95 !== null
                ? `[${fmt(result.ciLower95, 3)}, ${fmt(result.ciUpper95, 3)}]`
                : 'N/A'}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">SE: {fmt(result.baciStandardError, 3)}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">Hypothesis Test</p>
            <p className="text-xl font-semibold text-slate-900 mt-1">p = {fmtP(result.pValue)}</p>
            <p className="text-xs text-slate-500 mt-0.5">
              t = {fmt(result.testStatistic, 3)} | df = {fmt(result.degreesOfFreedom, 1)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">Group Deltas</p>
            <p className="text-sm font-semibold text-slate-900 mt-1">
              T: {gs.treatmentDelta !== null && gs.treatmentDelta !== undefined ? `${gs.treatmentDelta >= 0 ? '+' : ''}${fmt(gs.treatmentDelta, 3)}` : 'N/A'}
            </p>
            <p className="text-sm font-semibold text-slate-700">
              C: {gs.controlDelta !== null && gs.controlDelta !== undefined ? `${gs.controlDelta >= 0 ? '+' : ''}${fmt(gs.controlDelta, 3)}` : 'N/A'}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-700 rounded-md bg-slate-50 border border-slate-200 p-3">
          {result.interpretationSummary}
        </p>
      </Panel>

      {/* Dual Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="2×2 BACI Group Comparison & Counterfactual">
          <svg viewBox="0 0 380 210" className="w-full h-52" role="img" aria-label="BACI before after control impact comparison chart">
            <line x1="55" y1="25" x2="55" y2="175" stroke="#cbd5e1" strokeWidth="1" />
            <line x1="55" y1="175" x2="345" y2="175" stroke="#cbd5e1" strokeWidth="1" />
            <text x="48" y="34" textAnchor="end" fontSize="10" fill="#64748b">{yMax.toFixed(1)}</text>
            <text x="48" y="174" textAnchor="end" fontSize="10" fill="#64748b">{yMin.toFixed(1)}</text>
            <text x="120" y="194" textAnchor="middle" fontSize="11" fontWeight="600" fill="#334155">Before</text>
            <text x="275" y="194" textAnchor="middle" fontSize="11" fontWeight="600" fill="#334155">After</text>

            {/* Control trajectory */}
            {cb.mean !== null && ca.mean !== null && (
              <>
                <line x1="120" y1={mapY(cb.mean)} x2="275" y2={mapY(ca.mean)} stroke="#64748b" strokeWidth="2.5" />
                <circle cx="120" cy={mapY(cb.mean)} r="5" fill="#64748b" />
                <circle cx="275" cy={mapY(ca.mean)} r="5" fill="#64748b" />
              </>
            )}
            {/* Counterfactual dashed trajectory */}
            {tb.mean !== null && gs.counterfactualTreatmentAfter !== null && gs.counterfactualTreatmentAfter !== undefined && (
              <>
                <line
                  x1="120"
                  y1={mapY(tb.mean)}
                  x2="275"
                  y2={mapY(gs.counterfactualTreatmentAfter)}
                  stroke="#0f766e"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                />
                <circle cx="275" cy={mapY(gs.counterfactualTreatmentAfter)} r="4" fill="#ffffff" stroke="#0f766e" strokeWidth="2" />
              </>
            )}
            {/* Treatment trajectory */}
            {tb.mean !== null && ta.mean !== null && (
              <>
                <line x1="120" y1={mapY(tb.mean)} x2="275" y2={mapY(ta.mean)} stroke="#0284c7" strokeWidth="3" />
                <circle cx="120" cy={mapY(tb.mean)} r="5.5" fill="#0284c7" />
                <circle cx="275" cy={mapY(ta.mean)} r="5.5" fill="#0284c7" />
              </>
            )}
          </svg>
          <div className="flex flex-wrap gap-4 text-xs text-slate-600 mt-1">
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-sky-600 inline-block" /> Treatment</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-slate-500 inline-block" /> Control</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 border-t-2 border-dashed border-teal-700 inline-block" /> Counterfactual</span>
          </div>
        </Panel>

        <Panel title={`Time Series (${ts.frequency || 'W'} bins · ${ts.gapCount ?? 0} gap bucket(s))`}>
          {buckets.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">No time-series buckets available.</p>
          ) : (
            <svg viewBox="0 0 600 210" className="w-full h-52" role="img" aria-label="BACI time series showing gaps without zero imputation">
              <line x1="50" y1="25" x2="50" y2="178" stroke="#cbd5e1" strokeWidth="1" />
              <line x1="50" y1="178" x2="575" y2="178" stroke="#cbd5e1" strokeWidth="1" />
              <text x="44" y="34" textAnchor="end" fontSize="10" fill="#64748b">{tsMax.toFixed(1)}</text>
              <text x="44" y="176" textAnchor="end" fontSize="10" fill="#64748b">{tsMin.toFixed(1)}</text>

              {/* Highlight missing-both gap bands */}
              {buckets.map((b, i) =>
                b.isMissingBoth ? (
                  <rect key={b.bucket} x={mapTsX(i) - 4} y="25" width="8" height="153" fill="#fef3c7" opacity="0.65" />
                ) : null,
              )}

              {/* Control lines + CI whiskers */}
              {cSegs.map((pts, idx) => (
                <polyline key={`c-${idx}`} fill="none" stroke="#64748b" strokeWidth="2" points={pts} />
              ))}
              {buckets.map((b, i) =>
                b.control.mean !== null ? (
                  <g key={`cp-${b.bucket}`}>
                    {b.control.ciLow !== null && b.control.ciHigh !== null && b.control.ciLow !== b.control.ciHigh && (
                      <line x1={mapTsX(i)} y1={mapTsY(b.control.ciLow)} x2={mapTsX(i)} y2={mapTsY(b.control.ciHigh)} stroke="#94a3b8" strokeWidth="1.5" />
                    )}
                    <circle cx={mapTsX(i)} cy={mapTsY(b.control.mean)} r="3.2" fill="#64748b" />
                  </g>
                ) : null,
              )}

              {/* Treatment lines + CI whiskers */}
              {tSegs.map((pts, idx) => (
                <polyline key={`t-${idx}`} fill="none" stroke="#0284c7" strokeWidth="2.5" points={pts} />
              ))}
              {buckets.map((b, i) =>
                b.treatment.mean !== null ? (
                  <g key={`tp-${b.bucket}`}>
                    {b.treatment.ciLow !== null && b.treatment.ciHigh !== null && b.treatment.ciLow !== b.treatment.ciHigh && (
                      <line x1={mapTsX(i)} y1={mapTsY(b.treatment.ciLow)} x2={mapTsX(i)} y2={mapTsY(b.treatment.ciHigh)} stroke="#7dd3fc" strokeWidth="2" />
                    )}
                    <circle cx={mapTsX(i)} cy={mapTsY(b.treatment.mean)} r="3.5" fill="#0284c7" />
                  </g>
                ) : null,
              )}

              {buckets.length >= 2 && (
                <>
                  <text x="50" y="196" fontSize="9.5" fill="#64748b">{buckets[0].bucket}</text>
                  <text x="570" y="196" textAnchor="end" fontSize="9.5" fill="#64748b">{buckets[buckets.length - 1].bucket}</text>
                </>
              )}
            </svg>
          )}
          <p className="text-xs text-slate-500 mt-1">
            Lines intentionally break over missing sampling intervals (amber bands). Gaps are never filled with zero.
          </p>
        </Panel>
      </div>

      {/* 2x2 Cell Summary Table */}
      <Panel title="Cell Summary Statistics (n, mean, median, SD, SE, range)">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Cell</th>
                <th className="py-2 pr-3">n</th>
                <th className="py-2 pr-3">Sites</th>
                <th className="py-2 pr-3">Mean ({unit})</th>
                <th className="py-2 pr-3">Median</th>
                <th className="py-2 pr-3">SD</th>
                <th className="py-2 pr-3">SE</th>
                <th className="py-2">Min – Max</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[
                ['Treatment — Before', tb],
                ['Treatment — After', ta],
                ['Control — Before', cb],
                ['Control — After', ca],
              ].map(([label, c]) => {
                const cell = c as CellSummary;
                return (
                  <tr key={String(label)}>
                    <td className="py-2 pr-3 font-medium text-slate-800">{String(label)}</td>
                    <td className="py-2 pr-3">{cell.n}</td>
                    <td className="py-2 pr-3">{cell.siteCount ?? '-'}</td>
                    <td className="py-2 pr-3 font-mono">{fmt(cell.mean)}</td>
                    <td className="py-2 pr-3 font-mono">{fmt(cell.median)}</td>
                    <td className="py-2 pr-3 font-mono">{fmt(cell.sd)}</td>
                    <td className="py-2 pr-3 font-mono">{fmt(cell.se)}</td>
                    <td className="py-2 font-mono text-xs text-slate-600">
                      {cell.min !== null && cell.max !== null ? `${fmt(cell.min, 2)} – ${fmt(cell.max, 2)}` : 'N/A'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Multi-Model Comparison Table */}
      <Panel title="Statistical Model Comparison (Welch · OLS-HC3 · CR1 Cluster-Robust · REML LMM · Permutation/Bootstrap)">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Model</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Estimate</th>
                <th className="py-2 pr-3">SE</th>
                <th className="py-2 pr-3">95% CI</th>
                <th className="py-2 pr-3">p-value</th>
                <th className="py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {modelEntries.map(([mType, m]) => {
                const isPrimary = mType === result.primaryModelType;
                return (
                  <tr key={mType} className={isPrimary ? 'bg-sky-50/60' : ''}>
                    <td className="py-2 pr-3 font-medium text-slate-800 whitespace-nowrap">
                      {mType} {isPrimary && <Badge text="PRIMARY" tone="info" />}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge
                        text={String(m.status || 'UNKNOWN')}
                        tone={m.status === 'COMPUTED' ? 'success' : 'warning'}
                      />
                    </td>
                    <td className="py-2 pr-3 font-mono">{fmt(m.estimate)}</td>
                    <td className="py-2 pr-3 font-mono">{fmt(m.standardError)}</td>
                    <td className="py-2 pr-3 font-mono text-xs">
                      {typeof m.ciLower95 === 'number' && typeof m.ciUpper95 === 'number'
                        ? `[${fmt(m.ciLower95, 2)}, ${fmt(m.ciUpper95, 2)}]`
                        : 'N/A'}
                    </td>
                    <td className="py-2 pr-3 font-mono">{fmtP(m.pValue)}</td>
                    <td className="py-2 text-xs text-slate-600">
                      {String(m.reason || (typeof m.icc === 'number' ? `ICC=${m.icc.toFixed(3)}, G=${m.clusterCount}` : m.note || ''))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {diag.status === 'COMPUTED' && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-700 border-t border-slate-200 pt-3">
            <div>
              <span className="font-semibold">Shapiro–Wilk normality:</span> W={fmt(diag.shapiroWilkW, 3)}, p={fmtP(diag.shapiroWilkP)}
            </div>
            <div>
              <span className="font-semibold">Levene variance homogeneity:</span> F={fmt(diag.leveneStat, 3)}, p={fmtP(diag.leveneP)}
            </div>
            <div>
              <span className="font-semibold">Within-site lag-1 r / DW:</span> r={fmt(diag.lag1Autocorrelation, 3)} / DW={fmt(diag.durbinWatsonWithinSite, 3)}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};
