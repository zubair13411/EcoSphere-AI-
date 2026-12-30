import React from 'react';
import { Panel, Badge } from '../../components/ui';
import type { EvidenceAssessmentRecord } from './verificationTypes';

interface EvidenceAssessmentPanelProps {
  assessment?: EvidenceAssessmentRecord | null;
}

export const EvidenceAssessmentPanel: React.FC<EvidenceAssessmentPanelProps> = ({ assessment }) => {
  if (!assessment) {
    return (
      <Panel title="Evidence Quality Assessment" eyebrow="9-dimension rigorous evaluation">
        <p className="type-body-s text-[var(--color-text-secondary)] p-4 text-center">No evidence assessment recorded for this report.</p>
      </Panel>
    );
  }

  const getStatusTone = (status: string) => {
    switch (status) {
      case 'EXCELLENT':
        return 'success' as const;
      case 'ADEQUATE':
        return 'info' as const;
      case 'LIMITED':
        return 'warning' as const;
      default:
        return 'error' as const;
    }
  };

  return (
    <Panel
      title="Evidence Quality Assessment"
      eyebrow={`Evaluated by ${assessment.assessorDisplay} on ${new Date(assessment.createdAt).toLocaleDateString()}`}
      actions={<Badge text={`Overall Quality: ${assessment.overallQuality}`} tone={assessment.overallQuality === 'HIGH' ? 'success' : 'info'} />}
    >
      <div className="space-y-6">
        <div className="space-y-3">
          {assessment.dimensions.map((dim) => (
            <div key={dim.dimensionKey} className="p-3 bg-[var(--color-surface-sunken)] rounded-lg space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="type-label text-[var(--color-text-primary)] font-semibold">{dim.title}</span>
                <div className="flex items-center gap-2">
                  <Badge text={dim.status} tone={getStatusTone(dim.status)} size="sm" />
                  <span className="type-mono-s text-[var(--color-text-muted)]">{dim.score}/100</span>
                </div>
              </div>
              <p className="type-body-s text-[var(--color-text-secondary)]">{dim.detail}</p>
            </div>
          ))}
        </div>

        {assessment.limitations.length > 0 && (
          <div className="p-4 bg-[var(--color-surface-sunken)] rounded-xl border border-[var(--color-border)]">
            <h4 className="type-label text-[var(--color-text-primary)] mb-2">Identified Limitations & Notes</h4>
            <ul className="list-disc list-inside space-y-1 type-body-s text-[var(--color-text-secondary)]">
              {assessment.limitations.map((lim, idx) => (
                <li key={idx}>{lim}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
};
