import React from 'react';
import { Panel, Badge } from '../../components/ui';
import { getTrustScoreBand } from './trustScoreEngine';
import type { TrustScoreRecord } from './verificationTypes';

interface TrustScorePanelProps {
  trustScore?: TrustScoreRecord | null;
  history?: readonly TrustScoreRecord[];
}

export const TrustScorePanel: React.FC<TrustScorePanelProps> = ({ trustScore, history = [] }) => {
  if (!trustScore || trustScore.score === null) {
    return (
      <Panel title="Environmental TrustScore (v1.0.0)" eyebrow="Evidence quality & traceability assessment">
        <div className="p-4 text-center">
          <Badge text="Insufficient Data" tone="warning" />
          <p className="type-body-s text-[var(--color-text-secondary)] mt-2">
            {trustScore?.explanation || 'Insufficient information to compute deterministic TrustScore.'}
          </p>
        </div>
      </Panel>
    );
  }

  const band = trustScore.band ?? getTrustScoreBand(trustScore.score);
  const bandTone = band === 'Strong' ? 'success' : band === 'Partial' ? 'info' : 'warning';

  return (
    <Panel
      title="Environmental TrustScore (v1.0.0)"
      eyebrow="Deterministic evidence completeness & traceability"
      actions={<Badge text={`Confidence: ${trustScore.confidence}`} tone="info" />}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-[var(--color-surface-sunken)] rounded-xl">
          <div>
            <span className="type-label text-[var(--color-text-muted)]">Computed TrustScore</span>
            <div className="flex flex-wrap items-baseline gap-2.5 mt-1">
              <span className="text-4xl font-bold text-[var(--color-text-primary)]">{trustScore.score}</span>
              <span className="type-body-m text-[var(--color-text-secondary)]">/ 100</span>
              <Badge text={band} tone={bandTone} />
            </div>
          </div>
          <div className="space-y-1 text-right">
            <Badge text={`Data Sufficiency: ${trustScore.dataSufficiency}`} tone={trustScore.dataSufficiency === 'SUFFICIENT' ? 'success' : 'warning'} />
            <div className="type-mono-s text-[var(--color-text-muted)]">
              Alg. v{trustScore.algorithmVersion}
              {trustScore.versionNumber ? ` · Snapshot v${trustScore.versionNumber}` : ''}
            </div>
          </div>
        </div>

        <div>
          <h4 className="type-label text-[var(--color-text-primary)] mb-3">Component Scores</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {Object.entries(trustScore.componentScores).map(([key, val]) => {
              const label = key
                .replace(/([A-Z])/g, ' $1')
                .replace(/^./, (str) => str.toUpperCase());
              return (
                <div key={key} className="p-3 bg-[var(--color-surface-sunken)] rounded-lg flex items-center justify-between">
                  <span className="type-body-s text-[var(--color-text-secondary)]">{label}</span>
                  <div className="flex items-center gap-2">
                    <div className="w-24 bg-[var(--color-border)] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-[var(--color-primary)] h-full rounded-full"
                        style={{ width: `${Math.max(0, Math.min(100, val))}%` }}
                      />
                    </div>
                    <span className="type-mono-s font-semibold text-[var(--color-text-primary)] w-8 text-right">{val}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-3 bg-[var(--color-surface-sunken)] rounded-lg border border-[var(--color-border)]">
          <span className="type-label text-[var(--color-text-muted)] block mb-1">Methodology &amp; Rationale</span>
          <p className="type-body-s text-[var(--color-text-secondary)]">{trustScore.explanation}</p>
        </div>

        {history.length > 0 && (
          <div className="p-3 bg-[var(--color-surface-sunken)] rounded-lg border border-[var(--color-border)] space-y-2">
            <span className="type-label text-[var(--color-text-muted)] block">
              Historical Score Versions ({history.length})
            </span>
            <ul className="space-y-1.5">
              {history.map((item, idx) => {
                const itemBand = item.band ?? getTrustScoreBand(item.score);
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 type-body-s text-[var(--color-text-secondary)]"
                  >
                    <span className="type-mono-s font-medium text-[var(--color-text-primary)]">
                      v{item.versionNumber ?? idx + 1} · {item.score !== null ? `${item.score}/100 (${itemBand})` : 'Insufficient Data'}
                    </span>
                    <span className="type-mono-s text-[var(--color-text-muted)]">
                      {item.sourceRecordsCount} source record(s) · {new Date(item.calculatedAt).toLocaleString()}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
};
