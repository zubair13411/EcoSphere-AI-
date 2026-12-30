import React from 'react';
import { Badge, Panel } from '../../components/ui';
import type { ImpactAssumptionRecord, ImpactSensitivityRunRecord } from '../../server/impact/impactTypes';

interface Props {
  assumptions: ImpactAssumptionRecord[];
  sensitivityRuns: ImpactSensitivityRunRecord[];
  primaryEstimate: number | null;
  unit: string;
}

function assumptionTone(status: string): 'success' | 'warning' | 'error' | 'info' {
  const s = status.toUpperCase();
  if (s.includes('SPILLOVER') || s.includes('DIVERGENCE') || s.includes('CRITICAL')) return 'error';
  if (s.includes('NO_STRONG') || s.includes('ADEQUATE') || s.includes('LOW_LAG1') || s.includes('NO_CONNECTIVITY')) return 'success';
  if (s.includes('SYNTHETIC') || s.includes('IMBALANCED') || s.includes('AUTOCORRELATION') || s.includes('UNASSESSED')) return 'warning';
  return 'info';
}

export const BaciAssumptionsAndSensitivityPanel: React.FC<Props> = ({
  assumptions,
  sensitivityRuns,
  primaryEstimate,
  unit,
}) => {
  // Compute forest plot x-scale
  const bounds: number[] = [0];
  if (typeof primaryEstimate === 'number' && Number.isFinite(primaryEstimate)) bounds.push(primaryEstimate);
  for (const s of sensitivityRuns) {
    if (typeof s.ciLower95 === 'number') bounds.push(s.ciLower95);
    if (typeof s.ciUpper95 === 'number') bounds.push(s.ciUpper95);
    if (typeof s.estimate === 'number') bounds.push(s.estimate);
  }
  const minX = Math.min(...bounds);
  const maxX = Math.max(...bounds);
  const span = Math.max(0.5, maxX - minX);
  const mapPct = (val: number) => Math.max(2, Math.min(98, ((val - minX) / span) * 90 + 5));

  return (
    <div className="space-y-5">
      <Panel title="Assumption & Validity Diagnostics">
        {assumptions.length === 0 ? (
          <p className="text-sm text-slate-600">No assumption assessments recorded for this evaluation yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {assumptions.map((a) => (
              <div key={a.id} className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">{a.title}</h4>
                  <Badge text={a.status.replace(/_/g, ' ')} tone={assumptionTone(a.status)} />
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{a.evidenceSummary}</p>
                {a.limitations.length > 0 && (
                  <ul className="list-disc pl-4 text-xs text-slate-500 space-y-0.5">
                    {a.limitations.map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title={`Sensitivity Analysis Comparison (${unit})`}>
        {sensitivityRuns.length === 0 ? (
          <p className="text-sm text-slate-600">No sensitivity variants recorded for this evaluation.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Scenario</th>
                  <th className="py-2 pr-3">n</th>
                  <th className="py-2 pr-3">Estimate</th>
                  <th className="py-2 pr-3">95% CI Plot</th>
                  <th className="py-2 pr-3">Δ vs Primary</th>
                  <th className="py-2 pr-3">p-value</th>
                  <th className="py-2">Sign Consistent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sensitivityRuns.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-3 font-medium text-slate-800">{s.scenarioLabel}</td>
                    <td className="py-2 pr-3">{s.includedN}</td>
                    <td className="py-2 pr-3 font-mono">
                      {s.estimate !== null ? s.estimate.toFixed(3) : 'N/A'}
                    </td>
                    <td className="py-2 pr-3 min-w-[160px]">
                      {s.ciLower95 !== null && s.ciUpper95 !== null && s.estimate !== null ? (
                        <div className="relative h-5 rounded bg-slate-100">
                          <div
                            className="absolute top-0 bottom-0 w-px bg-slate-400"
                            style={{ left: `${mapPct(0)}%` }}
                          />
                          <div
                            className="absolute top-2 h-1 rounded bg-sky-500"
                            style={{
                              left: `${Math.min(mapPct(s.ciLower95), mapPct(s.ciUpper95))}%`,
                              width: `${Math.max(2, Math.abs(mapPct(s.ciUpper95) - mapPct(s.ciLower95)))}%`,
                            }}
                          />
                          <div
                            className="absolute top-1 h-3 w-3 -ml-1.5 rounded-full bg-slate-900"
                            style={{ left: `${mapPct(s.estimate)}%` }}
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">{s.status}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs text-slate-600">
                      {s.deltaFromPrimary !== null ? `${s.deltaFromPrimary >= 0 ? '+' : ''}${s.deltaFromPrimary.toFixed(3)}` : 'N/A'}
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs">
                      {s.pValue !== null ? (s.pValue < 0.0001 ? '< 0.0001' : s.pValue.toFixed(4)) : 'N/A'}
                    </td>
                    <td className="py-2">
                      {s.directionConsistent === null ? (
                        <Badge text="N/A" tone="neutral" />
                      ) : (
                        <Badge
                          text={s.directionConsistent ? 'YES' : 'NO'}
                          tone={s.directionConsistent ? 'success' : 'error'}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};
